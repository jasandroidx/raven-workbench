import type { ImportSummary } from '@/catalog/protocol';
import { formatMs } from './format';

type Props = {
  total: number;
  ms: number | null;
  summary: ImportSummary | null;
  inFlight: boolean;
  onOpenNotes: () => void;
};

export function StatusBar({ total, ms, summary, inFlight, onOpenNotes }: Props) {
  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-line bg-ink px-4 font-mono text-[10px] text-muted">
      <div className="flex items-center gap-2">
        <span className="tabular-nums">{total.toLocaleString('en-US')} rows</span>
        <span aria-hidden>·</span>
        {inFlight ? (
          <span className="text-brass">searching…</span>
        ) : (
          <span className="tabular-nums">{formatMs(ms)}</span>
        )}
        <span aria-hidden>·</span>
        <span>FTS5</span>
        {summary && (
          <>
            <span aria-hidden>·</span>
            <span className="truncate">{summary.pack.label}</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onOpenNotes}
        disabled={!summary}
        className="underline-offset-2 enabled:hover:text-bone enabled:hover:underline disabled:opacity-40"
      >
        Data notes
      </button>
    </footer>
  );
}
