import { FolderOpen } from 'lucide-react';
import type { ImportProgressState } from './useCatalog';

type Props = {
  onChooseFolder: () => void;
  importing: boolean;
  progress: ImportProgressState | null;
  error: string | null;
};

const PHASE_COPY: Record<string, string> = {
  parsing: 'Reading CSV files',
  hashing: 'Fingerprinting files',
  inserting: 'Writing the catalog',
  indexing: 'Indexing for search',
};

export function EmptyPack({ onChooseFolder, importing, progress, error }: Props) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-[420px] border border-line bg-cabinet p-6">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">No pack loaded</p>
        <h2 className="mt-2 font-display text-[26px] leading-tight text-bone">
          {importing ? 'Reading the extraction' : 'Choose the folder that holds the four CSVs'}
        </h2>
        <p className="mt-3 text-[12px] leading-relaxed text-muted">
          The browser reads <span className="font-mono text-[11px]">creatures.csv</span>,{' '}
          <span className="font-mono text-[11px]">items.csv</span>,{' '}
          <span className="font-mono text-[11px]">spells.csv</span> and{' '}
          <span className="font-mono text-[11px]">manifest-cd2.csv</span> from the folder you pick,
          and builds an in-memory database in a worker. Files are identified by their columns, not
          their names. Nothing is uploaded and nothing is written to disk.
        </p>

        {importing ? (
          <div className="mt-5">
            <div className="flex items-baseline justify-between font-mono text-[11px] text-muted">
              <span>{progress ? PHASE_COPY[progress.phase] : 'Preparing'}</span>
              <span className="tabular-nums">
                {progress ? `${progress.done} / ${progress.total}` : '—'}
              </span>
            </div>
            <div className="mt-2 h-1 w-full bg-line">
              <div
                className={`h-1 bg-brass transition-[width] duration-150 ${
                  progress && progress.total > 0 ? '' : 'animate-pulse'
                }`}
                style={{
                  width: progress && progress.total > 0
                    ? `${Math.min(100, (progress.done / progress.total) * 100)}%`
                    : '4%',
                }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onChooseFolder}
            className="mt-5 inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-2 text-[12px] text-bone hover:border-brass"
          >
            <FolderOpen size={14} aria-hidden />
            Choose folder
          </button>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 border-l-2 border-ember bg-ember/10 px-3 py-2 text-[12px] leading-relaxed text-bone"
          >
            {error}
          </p>
        )}

        <p className="mt-5 border-t border-line pt-3 text-[10px] leading-relaxed text-muted/80">
          Licensed game data is never committed to this repository. The digest shown after import is
          computed from the files you actually opened.
        </p>
      </div>
    </div>
  );
}
