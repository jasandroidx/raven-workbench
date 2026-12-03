import { useEffect, useRef } from 'react';
import { Database, Images, Search, X } from 'lucide-react';
import type { ImportSummary } from '@/catalog/protocol';
import { MODES, type Mode } from '@/modes';
import { cn } from '@/lib/utils';

type Props = {
  mode: Mode;
  onMode: (mode: Mode) => void;
  text: string;
  onText: (text: string) => void;
  onChooseFolder: () => void;
  /** Plain four-CSV pick for browsers whose folder dialog will not select a folder. */
  onChooseFiles: () => void;
  onOpenNotes: () => void;
  summary: ImportSummary | null;
  importing: boolean;
  /** Frame sets indexed from the folders picked so far; null before any pick. */
  frameCount: number | null;
  onChooseAssets: () => void;
};

export function TopBar({
  mode,
  onMode,
  text,
  onText,
  onChooseFolder,
  onChooseFiles,
  onOpenNotes,
  summary,
  importing,
  frameCount,
  onChooseAssets,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="flex h-14 shrink-0 items-center gap-5 border-b border-line bg-ink px-4">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-[18px] leading-none text-bone">Raven</span>
        <span className="text-[11px] uppercase tracking-[0.14em] text-muted">Workbench</span>
      </div>

      <nav className="flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Modes">
        {MODES.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onMode(item)}
            aria-current={item === mode ? 'page' : undefined}
            className={cn(
              'relative h-7 rounded-sm px-2.5 text-[12px] transition-colors',
              item === mode ? 'text-bone' : 'text-muted hover:text-bone',
            )}
          >
            {item}
            {item === mode && (
              <span className="absolute inset-x-2 -bottom-[13px] h-0.5 bg-brass" aria-hidden />
            )}
          </button>
        ))}
      </nav>

      {mode !== 'Browse' ? (
        <div className="ml-auto hidden font-mono text-[10px] text-muted md:block">
          {mode === 'Play'
            ? 'Play reads the card'
            : mode === 'Bench'
              ? 'Bench filters its own list'
              : 'Forge reads the files you open'}
        </div>
      ) : (
        <div className="relative ml-auto w-[300px] max-w-[42vw] xl:w-[380px]">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => onText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onText('');
                event.currentTarget.blur();
              }
            }}
            placeholder="Search by name or resref"
            aria-label="Search the active library"
            spellCheck={false}
            className="h-[34px] w-full rounded-sm border border-line-strong bg-cabinet pl-9 pr-9 text-[12px] text-bone placeholder:text-muted focus:border-brass focus:outline-none focus:ring-1 focus:ring-brass/40"
          />
          {text ? (
            <button
              type="button"
              onClick={() => {
                onText('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted hover:text-bone"
            >
              <X size={13} />
            </button>
          ) : (
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted">
              /
            </kbd>
          )}
        </div>
      )}

      {/* The frame-folder pick feeds the Bench. In the Forge it would look like a second,
          silent file picker, so it is not offered there. */}
      {mode !== 'Forge' && (
        <button
          type="button"
          onClick={onChooseAssets}
          title="Choose the folder that holds icons/ and the spell→animation map"
          className="hidden shrink-0 items-center gap-1.5 rounded-sm border border-line-strong px-2.5 py-1.5 text-[11px] text-bone hover:border-brass xl:inline-flex"
        >
          <Images size={13} aria-hidden />
          <span className="font-mono tabular-nums">
            {frameCount === null ? 'Frames' : frameCount.toLocaleString('en-US')}
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={onChooseFolder}
        className="flex items-center gap-2 rounded-sm border border-line-strong px-2.5 py-1.5 text-[11px] text-bone hover:border-brass"
        title={summary ? summary.pack.label : 'Load a game-data folder'}
      >
        <span
          className={cn('h-1.5 w-1.5 rounded-full', summary ? 'bg-verdigris' : 'bg-line-strong')}
          aria-hidden
        />
        <span className="max-w-[150px] truncate">{summary ? summary.pack.label : 'No pack'}</span>
      </button>

      <button
        type="button"
        onClick={onChooseFiles}
        title="Select the four CSV files instead of a folder"
        className="hidden shrink-0 rounded-sm px-1.5 py-1 text-[10px] text-muted hover:text-bone md:inline"
      >
        CSVs
      </button>

      <button
        type="button"
        onClick={onOpenNotes}
        disabled={!summary}
        aria-label="Data notes"
        title="Data notes"
        className="rounded-sm border border-line-strong p-1.5 text-muted enabled:hover:border-brass enabled:hover:text-bone disabled:opacity-40"
      >
        {importing ? (
          <span className="block h-3.5 w-3.5 animate-pulse rounded-full bg-brass/60" aria-hidden />
        ) : (
          <Database size={14} />
        )}
      </button>
    </header>
  );
}
