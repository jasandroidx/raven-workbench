import { Diamond, Hexagon, Play, Sparkles } from 'lucide-react';
import type { ImportSummary, Kind } from '@/catalog/protocol';
import { KIND_PLURAL, shortCount } from './format';
import { cn } from '@/lib/utils';

type Props = {
  kind: Kind;
  onKind: (kind: Kind) => void;
  summary: ImportSummary | null;
};

const PRIMARY: Kind[] = ['creature', 'item', 'spell'];

const ICONS: Record<Kind, typeof Hexagon> = {
  creature: Hexagon,
  item: Diamond,
  spell: Sparkles,
  animation: Play,
};

export function LibraryRail({ kind, onKind, summary }: Props) {
  const counts = summary?.counts ?? null;

  const row = (item: Kind, secondary = false) => {
    const Icon = ICONS[item];
    const active = item === kind;
    const count = counts ? counts[item] : null;
    return (
      <button
        key={item}
        type="button"
        onClick={() => onKind(item)}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'flex h-10 w-full items-center gap-2.5 rounded-sm px-2 text-left text-[13px] transition-colors',
          active ? 'bg-raised text-bone' : 'text-muted hover:bg-raised/60 hover:text-bone',
          secondary && 'mt-1',
        )}
      >
        <Icon size={15} strokeWidth={1.5} className={active ? 'text-brass' : 'text-muted'} aria-hidden />
        <span className="flex-1 truncate">{KIND_PLURAL[item]}</span>
        {item === 'animation' && (
          <span className="rounded-sm border border-line px-1 font-mono text-[9px] uppercase text-muted">
            bam
          </span>
        )}
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {count === null ? '0' : shortCount(count)}
        </span>
        {active && <span className="h-1 w-1 bg-brass" aria-hidden />}
      </button>
    );
  };

  return (
    <div className="p-3">
      <p className="px-2 pb-1.5 text-[11px] uppercase tracking-[0.12em] text-muted">Library</p>
      <div className="space-y-0.5">{PRIMARY.map((item) => row(item))}</div>
      <div className="my-2 border-t border-line" />
      {row('animation', true)}
      <p className="mt-2 px-2 text-[10px] leading-snug text-muted/80">
        Animations come from the manifest only. Frames live outside this repo and the BAMC
        signatures are unverified.
      </p>
    </div>
  );
}
